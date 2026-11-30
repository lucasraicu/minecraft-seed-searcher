import type {CrownBidderEvidence} from '../core/auction_bid_evidence.js';
import type { Player } from '@minecraft/server';
import { ActionFormData, MessageFormData, ModalFormData } from '@minecraft/server-ui';
import { CROWN_LOTS, crownMinimumBid } from '../core/auction_calendar.js';
import { utcEpochToChicagoCivil } from '../core/lottery_schedule.js';
import { validateIntegerText, sanitizeDisplayName, SessionManager } from './validation.js';
import { itemIcon } from './item_presentation.js';

export interface CrownMenuAuction {
  id: string; day: number; revision: number; currentBid: number;
  highBidderName: string | null; ownBidCoins: number; closesAt: number; settlesAt: number;
  status: 'OPEN' | 'SETTLED' | 'NO_BIDS';
  bidders?:readonly (CrownBidderEvidence&{displayName:string})[];
}
export interface CrownMenuClaim {
  id: string; day: number; revision: number; winningBidCoins: number;
  status: 'PENDING' | 'DELIVERY_INTENT' | 'CLAIMED' | 'BLOCKED';
}
export interface CrownMenuSnapshot {
  activated: boolean; availableCoins: number; maxBidCoins: number;
  nextBidSequence: number; auction: CrownMenuAuction | null; claims: readonly CrownMenuClaim[];
}
type MenuResult = { ok: true; message: string } | { ok: false; message: string };
/** Adapter is supplied by the integrating chat. Every mutation must revalidate
 * ownership, card/access, revision, funds and durable transaction state server-side.
 * Menus never change ledger records or grant rewards themselves.
 */
export interface CrownAuctionMenuPort {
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
}

const sessions = new Set<string>();
const clean = (value: string): string => sanitizeDisplayName(value, 48);
export function chicagoTime(epoch: number): string {
  const civil = utcEpochToChicagoCivil(epoch);
  return `${civil.dateKey} ${String(civil.hour).padStart(2, '0')}:${String(civil.minute).padStart(2, '0')} Chicago`;
}
function lotName(day: number): string { return CROWN_LOTS[day - 1]?.name ?? 'Unavailable lot'; }
/** The lot's headline item (its first item), shown as the button icon. */
function lotIcon(day: number): string | undefined { const first = CROWN_LOTS[day - 1]?.items[0]; return first ? itemIcon(first.typeId) : undefined; }
function lotDetails(day: number): string {
  const lot = CROWN_LOTS[day - 1];
  if (!lot) throw new Error('Auction catalog day unavailable');
  return `Day ${lot.day}: ${lot.name}\n${lot.delivery === 'BUNDLE' ? 'One physical bundle containing:' : 'Reward contents:'}\n` +
    lot.items.map(item => `${item.amount} × ${item.typeId.replace('minecraft:', '').replace(/_/g, ' ')}` +
      (item.potion ? ' (standard weakness)' : '') +
      (item.enchantments ? ` — ${Object.entries(item.enchantments).map(([id, level]) => `${id.replace(/_/g, ' ')} ${level}`).join(', ')}` : '')).join('\n') +
    '\nEquipment has full durability. Rewards wait safely for collection at a teller, including while you are offline.';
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
        player.sendMessage('§eVisit a teller to activate your bank card, then carry your paired card in your inventory.'); return false;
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
      const open = auction?.status === 'OPEN' && (port.now?.() ?? Date.now()) < auction.closesAt;
      const minimum=crownMinimumBid(auction?.currentBid??0);
      const standing=auction?.ownBidCoins ? 'You are leading' : auction?.currentBid ? `Leader · ${clean(auction.highBidderName??'Player')}` : 'No bids yet';
      const info=auction ? `§6${lotName(auction.day)}§r · Day ${auction.day}\n${standing} · ${auction.currentBid} coins\n`+
        `${auction.currentBid?'Next valid bid':'Opening minimum'}: ${minimum} coins\nBidding closes: ${chicagoTime(auction.closesAt)}\nSettlement: ${chicagoTime(auction.settlesAt)}\n\n`+
        `Your held funds: ${auction.ownBidCoins} coins · Available: ${state.availableCoins} coins\n`+
        (open?'Outbid coins return to your account.':'Bidding is closed.') : 'No auction is scheduled. Check the calendar for upcoming rewards.';
      const form = new ActionFormData().title('Daily Crown Auction').body(info)
        .button(open ? `Review a bid · ${minimum}+ coins` : 'Refresh status','textures/items/gold_ingot')
        .button('Lots & calendar','textures/items/book_normal').button('My rewards','textures/blocks/chest_front')
        .button('Close').button('Ranked bidders & history','textures/items/paper');
      const response = await form.show(player);
      if (!allowed() || response.canceled || response.selection === undefined || response.selection === 3) return;
      if(response.selection===4&&auction){await showBidderHistory(player,port,accountId,auction.id,allowed);continue;}
      if (response.selection === 1) { await showCalendar(player, allowed); continue; }
      if (response.selection === 2) {
        await showRewardStatus(player, port, accountId, allowed); continue;
      }
      if (response.selection !== 0 || !open || !auction) continue;
      const min = crownMinimumBid(auction.currentBid);
      const amountForm = await new ModalFormData().title(`Bid: ${lotName(auction.day)}`)
        .textField(`Whole coins — minimum ${min}; maximum ${state.maxBidCoins}`, 'Bid amount').show(player);
      if (!allowed() || amountForm.canceled || !amountForm.formValues) return;
      const parsed = validateIntegerText(typeof amountForm.formValues[0] === 'string' ? amountForm.formValues[0] : '', min, state.maxBidCoins, 'Bid');
      if (!parsed.valid) { player.sendMessage(`§e${parsed.error}`); continue; }
      const amount = parsed.value!;
      const confirmation = await new MessageFormData().title('Confirm Crown bid')
        .body(`${lotDetails(auction.day)}\n\nYour total bid: ${amount} coins.\nAdditional coins held: ${Math.max(0, amount - auction.ownBidCoins)}.\nAvailable after bid: ${state.availableCoins-Math.max(0,amount-auction.ownBidCoins)} coins.\nOutbid funds are returned to your account; capped refunds stay protected for collection.`)
        .button1('Confirm bid').button2('Cancel').show(player);
      if (!allowed() || confirmation.canceled || confirmation.selection !== 0) return;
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

async function showBidderHistory(player:Player,port:CrownAuctionMenuPort,accountId:string,auctionId:string,allowed:()=>boolean):Promise<void>{
 let page=0;
 for(let step=0;step<50&&allowed();step++){
  const auction=port.snapshot(accountId).auction;if(!auction||auction.id!==auctionId)return;
  const rows=(auction.bidders??[]).map(row=>({...row,recent:row.recent.map(bid=>({...bid}))}));
  page=Math.min(page,Math.max(0,Math.ceil(rows.length/8)-1));const visible=rows.slice(page*8,page*8+8);
  const form=new ActionFormData().title('Ranked Crown bidders').body(`Highest recorded accepted bid per bidder. Earlier bids from before this update may be unavailable. These are historical bids; only the current leader’s funds remain held.\nPage ${page+1}/${Math.max(1,Math.ceil(rows.length/8))}\n${rows.length?'Select a bidder for recent accepted raises.':'No recorded bidder history. Bids accepted before this update may be unavailable.'}`);
  visible.forEach((row,i)=>form.button(`${page*8+i+1}. ${clean(row.displayName)} — ${row.highest} coins`));
  form.button('Previous page').button('Next page').button('Back');
  const response=await form.show(player);if(!allowed()||response.canceled||response.selection===undefined||response.selection===visible.length+2)return;
  if(response.selection===visible.length){page=Math.max(0,page-1);continue;}if(response.selection===visible.length+1){page++;continue;}
  const chosen=visible[response.selection];if(!chosen)return;
  await new ActionFormData().title(clean(chosen.displayName)).body(`${chosen.acceptedCount} recorded accepted bids. Showing latest ${chosen.recent.length}.\n\n`+chosen.recent.slice().reverse().map(bid=>`${bid.amount} coins · ${chicagoTime(bid.at)}`).join('\n')).button('Back to ranking').show(player);
 }
}

async function showRewardStatus(player: Player, port: CrownAuctionMenuPort, accountId: string, allowed: () => boolean): Promise<void> {
  let page = 0;
  for (let step = 0; step < 50 && allowed(); step++) {
    const claims = port.snapshot(accountId).claims.map(claim => ({ ...claim }));
    page = Math.min(page, Math.max(0, Math.ceil(claims.length / 8) - 1));
    const rows = claims.slice(page * 8, page * 8 + 8);
    const form = new ActionFormData().title('My Crown Rewards')
      .body(`Visit a teller to collect ready rewards. Offline winners keep their claims.\nPage ${page + 1}/${Math.max(1, Math.ceil(claims.length / 8))}`);
    for (const claim of rows) form.button(`${lotName(claim.day)}\n${claim.status === 'PENDING' ? 'Ready at the teller' : claim.status === 'CLAIMED' ? 'Collected' : 'Held for operator review'}`, lotIcon(claim.day));
    form.button('Previous page').button('Next page').button('Back');
    const response = await form.show(player);
    if (!allowed() || response.canceled || response.selection === undefined || response.selection === rows.length + 2) return;
    if (response.selection === rows.length) { page = Math.max(0, page - 1); continue; }
    if (response.selection === rows.length + 1) { page = Math.min(Math.max(0, Math.ceil(claims.length / 8) - 1), page + 1); continue; }
    const chosen = rows[response.selection];
    if (!chosen) return;
    await new ActionFormData().title(lotName(chosen.day)).body(`${lotDetails(chosen.day)}\n\nWinning bid: ${chosen.winningBidCoins} coins.\n${chosen.status === 'PENDING' ? 'Ready to collect at a teller.' : chosen.status === 'CLAIMED' ? 'Already collected.' : 'Ask an operator to review this saved delivery.'}`)
      .button('Back to my rewards').show(player);
  }
}

async function showCalendar(player: Player, allowed: () => boolean): Promise<void> {
  let page = 0;
  for (let step = 0; step < 50 && allowed(); step++) {
    const lots = CROWN_LOTS.slice(page * 6, page * 6 + 6);
    const form = new ActionFormData().title(`Crown Calendar — ${page + 1}/4`).body('Choose a lot to view its exact contents.');
    for (const lot of lots) form.button(`Day ${lot.day}: ${lot.name}`, lotIcon(lot.day));
    form.button('Previous page').button('Next page').button('Back');
    const result = await form.show(player);
    if (!allowed() || result.canceled || result.selection === undefined || result.selection === lots.length + 2) return;
    if (result.selection === lots.length) { page = Math.max(0, page - 1); continue; }
    if (result.selection === lots.length + 1) { page = Math.min(3, page + 1); continue; }
    const lot = lots[result.selection];
    if (!lot) return;
    await new ActionFormData().title(lot.name).body(lotDetails(lot.day)).button('Back to calendar').show(player);
  }
}

export async function openCrownClaimsMenu(player: Player, port: CrownAuctionMenuPort, options: CrownMenuOptions = {}): Promise<void> {
  await withSession(player, port, 'claims', async (accountId, allowed) => {
    let page = 0;
    for (let step = 0; step < 50 && allowed(); step++) {
      const claims = port.snapshot(accountId).claims.map(claim => ({ ...claim }));
      page = Math.min(page, Math.max(0, Math.ceil(claims.length / 8) - 1));
      const rows = claims.slice(page * 8, page * 8 + 8);
      const form = new ActionFormData().title('Crown Auction Rewards')
        .body(claims.length ? `Page ${page + 1}/${Math.ceil(claims.length / 8)}. Make room for the entire reward before collecting.` : 'No auction rewards yet. Offline winners can collect here after settlement.');
      for (const claim of rows) form.button(`${lotName(claim.day)}\n${claim.status === 'PENDING' ? 'Ready to collect' : claim.status === 'CLAIMED' ? 'Collected' : 'Held for operator review'}`, lotIcon(claim.day));
      form.button('Previous page').button('Next page').button('Close');
      const response = await form.show(player);
      if (!allowed() || response.canceled || response.selection === undefined || response.selection === rows.length + 2) return;
      if (response.selection === rows.length) { page = Math.max(0, page - 1); continue; }
      if (response.selection === rows.length + 1) { page = Math.min(Math.max(0, Math.ceil(claims.length / 8) - 1), page + 1); continue; }
      const chosen = rows[response.selection];
      if (!chosen) return;
      if (chosen.status !== 'PENDING') {
        player.sendMessage(chosen.status === 'CLAIMED' ? '§eThis reward has already been collected.' : '§eDelivery needs operator review. Your saved claim will not be automatically reissued.'); continue;
      }
      const confirm = await new MessageFormData().title('Collect Crown reward')
        .body(`${lotDetails(chosen.day)}\n\nWinning bid: ${chosen.winningBidCoins} coins (already paid).\nCollection fee: 0 coins.`)
        .button1('Collect reward').button2('Cancel').show(player);
      if (!allowed() || confirm.canceled || confirm.selection !== 0) return;
      const fresh = port.snapshot(accountId).claims.find(claim => claim.id === chosen.id);
      if (!fresh || fresh.status !== 'PENDING' || fresh.revision !== chosen.revision) {
        player.sendMessage('§eThe saved claim changed. Reopen this menu to check its status.'); return;
      }
      const result = port.claim({ accountId, claimId: chosen.id, expectedRevision: chosen.revision });
      player.sendMessage(`${result.ok ? '§a' : '§c'}${result.message}`);
      return;
    }
  }, options);
}
